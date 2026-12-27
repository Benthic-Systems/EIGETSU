# Make both cutscenes browser-playable (robust muxing).
import av, os
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))

def convert(src, dst, codec, container):
    inp = av.open(os.path.join(INSTALL, src))
    vs = inp.streams.video[0]
    out = av.open(os.path.join(OUT, dst), "w", format=container)
    ost = out.add_stream(codec, rate=vs.average_rate or 30)
    ost.width = vs.codec_context.width
    ost.height = vs.codec_context.height
    ost.pix_fmt = "yuv420p"
    ost.time_base = vs.time_base
    n = 0
    for frame in inp.decode(video=0):
        frame.pts = None
        for packet in ost.encode(frame):
            out.mux(packet)
        n += 1
    for packet in ost.encode():
        out.mux(packet)
    out.close(); inp.close()
    print("wrote", dst, os.path.getsize(os.path.join(OUT, dst)), "bytes,", n, "frames")

try:
    convert("41def5c7.bin", "MV00_03-animatic.mp4", "h264", "mp4")
    convert("d9fdc8e8.bin", "MV00_02.mp4", "h264", "mp4")
except Exception as e:
    print("h264/mp4 failed:", e)
    convert("41def5c7.bin", "MV00_03-animatic.webm", "vp8", "webm")
    convert("d9fdc8e8.bin", "MV00_02.webm", "vp8", "webm")
