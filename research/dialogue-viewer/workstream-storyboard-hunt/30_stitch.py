# Stitch the animatic against MV00_02 along the project owner's matched timestamps.
import av, json, os
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
AN = os.path.join(INSTALL, "41def5c7.bin")
FI = os.path.join(INSTALL, "d9fdc8e8.bin")
PAIRS = [[0,48.76],[5.46,56.84],[8.39,59.17],[14.92,62.11],[16.83,65.58],[18.93,68.29],[20.35,68.88],[22.16,70.69],[25.1,73.65],[29.32,75.7],[47.99,77.88],[49.94,78.97],[52.36,79.49],[55.28,82.53],[56.54,83.5],[59.32,86.47],[61.38,87.3],[64.41,89.1],[66.12,89.97],[67.19,90.57],[68.09,92.95],[71.23,97.76]]
W, H = 960, 540
FPS = 30

out = av.open(os.path.join(OUT, "mv00-03-vs-02-stitched.webm"), "w", format="webm")
ost = out.add_stream("libvpx", rate=FPS)
ost.width, ost.height, ost.pix_fmt = 2 * W, H, "yuv420p"
ost.bit_rate = 2500000

written = 0
for (a0, b0), (a1, b1) in zip(PAIRS, PAIRS[1:]):
    n = max(2, int(round((a1 - a0) * FPS)))
    ca = av.open(AN); ca.seek(int(max(0.0, a0 - 1) * 1000000))
    cf = av.open(FI); cf.seek(int(max(0.0, b0 - 1) * 1000000))
    ga, gf = ca.decode(video=0), cf.decode(video=0)
    fa = next((f for f in ga if f.time >= a0 - 1e-3), None)
    ff = next((f for f in gf if f.time >= b0 - 1e-3), None)
    for k in range(n):
        p = k / (n - 1) if n > 1 else 0.0
        ta, tb = a0 + p * (a1 - a0), b0 + p * (b1 - b0)
        while fa is not None and fa.time < ta - 1e-3: fa = next(ga, None)
        while ff is not None and ff.time < tb - 1e-3: ff = next(gf, None)
        left = Image.fromarray(fa.to_ndarray(format="rgb24")).resize((W, H)) if fa else Image.new("RGB", (W, H))
        right = Image.fromarray(ff.to_ndarray(format="rgb24")).resize((W, H)) if ff else Image.new("RGB", (W, H))
        canvas = Image.new("RGB", (2 * W, H))
        canvas.paste(left, (0, 0)); canvas.paste(right, (W, 0))
        draw = ImageDraw.Draw(canvas)
        draw.rectangle([0, 0, 340, 18], fill=(0, 0, 0))
        draw.text((4, 3), "MV00_03 animatic  " + ("%06.2f" % (fa.time if fa else ta)) + "s", fill=(255, 230, 120))
        draw.rectangle([W, 0, W + 200, 18], fill=(0, 0, 0))
        draw.text((W + 4, 3), "MV00_02  " + ("%06.2f" % (ff.time if ff else tb)) + "s", fill=(255, 230, 120))
        for packet in ost.encode(av.VideoFrame.from_image(canvas)):
            out.mux(packet)
        written += 1
    ca.close(); cf.close()
for packet in ost.encode():
    out.mux(packet)
out.close()
json.dump({"pairs": PAIRS, "outputFrames": written, "fps": FPS}, open(os.path.join(OUT, "stitch-index.json"), "w"), indent=1)
print("stitched frames:", written, "seconds:", round(written / FPS, 1))
