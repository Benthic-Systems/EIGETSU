# 22_decode.py - decode a base64 Ogg Vorbis stream from stdin with PyAV.
import sys, base64, io
import av
data = base64.b64decode(sys.stdin.read())
container = av.open(io.BytesIO(data), format="ogg")
stream = container.streams.audio[0]
frames = 0
samples = 0
import numpy as np
peak = 0.0
rms = []
for frame in container.decode(stream):
    a = frame.to_ndarray()
    frames += 1
    samples += a.shape[-1]
    peak = max(peak, float(np.abs(a).max()))
    rms.append(float(np.sqrt((a.astype(np.float64) ** 2).mean())))
print({"codec": stream.codec_context.name, "channels": stream.codec_context.channels,
       "sample_rate": stream.codec_context.sample_rate, "frames": frames, "samples": samples,
       "seconds": samples / stream.codec_context.sample_rate, "peak": round(peak, 4),
       "rms_mean": round(sum(rms) / len(rms), 5) if rms else 0})
