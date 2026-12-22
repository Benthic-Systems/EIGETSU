# Individual playable copies with burned timecode.
import av, os
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))

def convert(src, dst, label):
    inp = av.open(os.path.join(INSTALL, src))
    vs = inp.streams.video[0]
    out = av.open(os.path.join(OUT, dst), "w", format="webm")
    ost = out.add_stream("libvpx", rate=vs.average_rate or 30)
    ost.width = vs.codec_context.width
    ost.height = vs.codec_context.height
    ost.pix_fmt = "yuv420p"
    ost.bit_rate = 2000000
    n = 0
    for frame in inp.decode(video=0):
        t = float(frame.time or 0)
        img = Image.fromarray(frame.to_ndarray(format="rgb24"))
        draw = ImageDraw.Draw(img)
        text = label + "  " + ("%06.2f" % t) + "s  f" + str(n)
        draw.rectangle([0, 0, 15 + 7 * len(text), 18], fill=(0, 0, 0))
        draw.text((4, 3), text, fill=(255, 230, 120))
        for packet in ost.encode(av.VideoFrame.from_image(img)):
            out.mux(packet)
        n += 1
    for packet in ost.encode():
        out.mux(packet)
    out.close(); inp.close()
    check = av.open(os.path.join(OUT, dst))
    dur = float(check.duration) / 1e6 if check.duration else None
    check.close()
    print(dst, n, "frames", round(dur, 2) if dur else None, "s")

convert("7246ccc0.bin", "7246ccc0.webm", "7246ccc0")
convert("11a14f85.bin", "MV00_05.webm", "MV00_05")
