# Make both cutscenes browser-playable.
import av, os, json
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
encoders = set(av.codecs_available)
print("h264:", "h264" in encoders, "vp9:", "vp9" in encoders, "vp8:", "vp8" in encoders)

def convert(src, dst, codec, container):
    inp = av.open(os.path.join(INSTALL, src))
    vs = inp.streams.video[0]
    out = av.open(os.path.join(OUT, dst), "w", format=container)
    ost = out.add_stream(codec, rate=vs.average_rate or 30)
    ost.width = vs.codec_context.width
    ost.height = vs.codec_context.height
    ost.pix_fmt = "yuv420p"
    for frame in inp.decode(video=0):
        for packet in ost.encode(frame):
            out.mux(packet)
    for packet in ost.encode():
        out.mux(packet)
    out.close(); inp.close()
    print("wrote", dst, os.path.getsize(os.path.join(OUT, dst)))

codec = "h264" if "h264" in encoders else "vp9"
container = "mp4" if codec == "h264" else "webm"
convert("41def5c7.bin", "MV00_03-animatic." + container, codec, container)
convert("d9fdc8e8.bin", "MV00_02." + container, codec, container)
