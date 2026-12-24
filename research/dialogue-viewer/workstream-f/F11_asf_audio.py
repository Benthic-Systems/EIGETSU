# F11_asf_audio.py - decode a bounded WAV sample of MV00_03's embedded WMA audio.
import sys, wave
import av
import numpy as np
src, out, seconds = sys.argv[1], sys.argv[2], float(sys.argv[3])
container = av.open(src)
stream = container.streams.audio[0]
rate, channels = stream.codec_context.sample_rate, stream.codec_context.channels
limit = int(seconds * rate)
chunks = []
total = 0
for frame in container.decode(stream):
    a = frame.to_ndarray()
    if a.ndim == 2:
        a = a.T  # plansar/fltp -> (samples, channels)
    chunks.append(a)
    total += a.shape[0]
    if total >= limit:
        break
data = np.concatenate(chunks, axis=0)[:limit]
if data.dtype.kind == "f":
    data = np.clip(data, -1.0, 1.0)
    data = (data * 32767).astype(np.int16)
else:
    data = data.astype(np.int16)
with wave.open(out, "wb") as w:
    w.setnchannels(channels)
    w.setsampwidth(2)
    w.setframerate(rate)
    w.writeframes(data.tobytes())
print({"src": src, "out": out, "codec": stream.codec_context.name, "rate": rate,
       "channels": channels, "seconds_written": data.shape[0] / rate})
