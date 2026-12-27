# F12_poc_probe.py - probe MV00_03 (41def5c7.bin) streams.
import av
c = av.open(r"<GAME_INSTALL>\ebc8c781\41def5c7.bin")
out = {"format": c.format.name, "duration_s": c.duration / 1000000 if c.duration else None, "streams": []}
for s in c.streams:
    out["streams"].append({"type": s.type, "codec": s.codec_context.name, "duration_s": (s.duration * s.time_base if s.duration else None),
        "channels": getattr(s.codec_context, "channels", None), "rate": getattr(s.codec_context, "sample_rate", None),
        "width": getattr(s.codec_context, "width", None), "height": getattr(s.codec_context, "height", None)})
print(out)
