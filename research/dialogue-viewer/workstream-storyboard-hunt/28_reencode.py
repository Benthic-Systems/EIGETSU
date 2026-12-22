# Re-encode both cutscenes with a burned-in timecode and a correct duration.
import av, os
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))

def convert(src, dst, label, codec, container):
    inp = av.open(os.path.join(INSTALL, src))
    vs = inp.streams.video[0]
    out = av.open(os.path.join(OUT, dst), "w", format=container)
    ost = out.add_stream(codec, rate=vs.average_rate or 30)
    ost.width = vs.codec_context.width
    ost.height = vs.codec_context.height
    ost.pix_fmt = "yuv420p"
    n = 0
    for frame in inp.decode(video=0):
        t = float(frame.time or 0)
        img = Image.fromarray(frame.to_ndarray(format="rgb24"))
        draw = ImageDraw.Draw(img)
        text = label + "  " + ("%06.2f" % t) + "s  f" + str(n)
        draw.rectangle([0, 0, 15 + 7 * len(text), 18], fill=(0, 0, 0))
        draw.text((4, 3), text, fill=(255, 230, 120))
        frame = av.VideoFrame.from_image(img)
        for packet in ost.encode(frame):
            out.mux(packet)
        n += 1
    for packet in ost.encode():
        out.mux(packet)
    out.close(); inp.close()
    check = av.open(os.path.join(OUT, dst))
    dur = float(check.duration) / 1e6 if check.duration else None
    check.close()
    print(dst, "frames", n, "duration", round(dur, 2) if dur else None)

try:
    convert("41def5c7.bin", "MV00_03-animatic.mp4", "MV00_03 animatic", "libx264", "mp4")
    convert("d9fdc8e8.bin", "MV00_02.mp4", "MV00_02", "libx264", "mp4")
    print("using mp4")
except Exception as e:
    print("mp4 path failed:", e)
    convert("41def5c7.bin", "MV00_03-animatic.webm", "MV00_03 animatic", "libvpx", "webm")
    convert("d9fdc8e8.bin", "MV00_02.webm", "MV00_02", "libvpx", "webm")
    print("using webm")
