# 23_decode_multi.py - decode base64 NDJSON streams with PyAV.
import sys, json, base64, io
import av
import numpy as np
path = sys.argv[1]
for line in open(path, encoding="utf8"):
    j = json.loads(line)
    try:
        container = av.open(io.BytesIO(base64.b64decode(j["base64"])), format="ogg")
        stream = container.streams.audio[0]
        frames = samples = 0; peak = 0.0; rms = []
        for frame in container.decode(stream):
            a = frame.to_ndarray(); frames += 1; samples += a.shape[-1]
            peak = max(peak, float(np.abs(a).max())); rms.append(float(np.sqrt((a.astype(np.float64) ** 2).mean())))
        print(json.dumps({"bank": j["bank"], "index": j["index"], "codec": stream.codec_context.name,
            "channels": stream.codec_context.channels, "rate": stream.codec_context.sample_rate,
            "samples": samples, "seconds": round(samples / stream.codec_context.sample_rate, 3),
            "peak": round(peak, 3), "rms": round(sum(rms) / len(rms), 4) if rms else 0, "ok": True}))
    except Exception as e:
        print(json.dumps({"bank": j["bank"], "index": j["index"], "ok": False, "error": str(e)}))
